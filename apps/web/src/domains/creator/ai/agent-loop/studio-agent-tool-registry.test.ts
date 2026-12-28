import { describe, expect, it } from "vitest";

import { emptyStudioComicWorldDocument } from "@toonstudio/contracts/studio-comic-world";

import {
  AGENT_TOOL_NAMES,
  AGENT_TOOL_REGISTRY,
  compileStoryPromptForAgent,
  createAgentOperationId,
  listAgentTools,
  RISK_CLASS_BADGE_KO,
  runLocalPreflightCheck,
  runLocalReverseCheck,
  validateAgentToolInput,
} from "./studio-agent-tool-registry";

describe("studio-agent-tool-registry", () => {
  it("exposes all 8 account MCP tools plus 3 local tools (2 read-only, 1 local-mutation) with risk classes", () => {
    const tools = listAgentTools();
    expect(tools).toHaveLength(11);
    expect(tools.filter((tool) => tool.mcpContract)).toHaveLength(8);
    expect(tools.filter((tool) => !tool.mcpContract)).toHaveLength(3);
    expect(AGENT_TOOL_NAMES).toContain("studio.local.assemble_storyboard_cuts");
    expect(AGENT_TOOL_NAMES).toContain("studio.account.status");
    expect(AGENT_TOOL_NAMES).toContain("studio.account.list_projects");
    expect(AGENT_TOOL_NAMES).toContain("studio.account.list_sessions");
    expect(AGENT_TOOL_NAMES).toContain("studio.account.get_session");
    expect(AGENT_TOOL_NAMES).toContain("studio.account.get_world");
    expect(AGENT_TOOL_NAMES).toContain("studio.account.save_world");
    expect(AGENT_TOOL_NAMES).toContain("studio.account.save_story");
    expect(AGENT_TOOL_NAMES).toContain("studio.account.generate_text");
    expect(RISK_CLASS_BADGE_KO).toEqual({
      "read-only": "읽기",
      "local-mutation": "로컬",
      "remote-billable": "외부",
    });
    expect(AGENT_TOOL_REGISTRY["studio.account.save_world"].riskClass).toBe("local-mutation");
    expect(AGENT_TOOL_REGISTRY["studio.account.save_story"].riskClass).toBe("local-mutation");
    expect(AGENT_TOOL_REGISTRY["studio.account.generate_text"].riskClass).toBe("remote-billable");
    expect(AGENT_TOOL_REGISTRY["studio.account.generate_text"].requiresExternalConsent).toBe(true);
    expect(AGENT_TOOL_REGISTRY["studio.local.preflight_check"].riskClass).toBe("read-only");
    expect(AGENT_TOOL_REGISTRY["studio.local.reverse_check"].riskClass).toBe("read-only");
    expect(AGENT_TOOL_REGISTRY["studio.local.assemble_storyboard_cuts"].riskClass).toBe("local-mutation");
    expect(AGENT_TOOL_REGISTRY["studio.local.assemble_storyboard_cuts"].requiresDryRun).toBe(true);
    expect(AGENT_TOOL_REGISTRY["studio.local.assemble_storyboard_cuts"].mutation).toBe(true);
    expect(AGENT_TOOL_REGISTRY["studio.local.assemble_storyboard_cuts"].mcpContract).toBe(false);
  });

  it("validates account mutation contracts strictly (operationId, revision, maxCredits, extra keys)", () => {
    const opId = createAgentOperationId();
    expect(opId.length).toBeGreaterThanOrEqual(16);

    expect(
      validateAgentToolInput("studio.account.save_world", {
        operationId: opId,
        expectedOwnerId: "user-1",
        baseRevision: 2,
        document: emptyStudioComicWorldDocument(),
        dryRun: true,
      }).ok,
    ).toBe(true);

    expect(
      validateAgentToolInput("studio.account.save_world", {
        operationId: "short",
        expectedOwnerId: "user-1",
        baseRevision: 2,
        document: emptyStudioComicWorldDocument(),
      }).ok,
    ).toBe(false);

    expect(
      validateAgentToolInput("studio.account.save_story", {
        operationId: opId,
        sessionId: "sess-1",
        expectedRevision: 1,
        title: "1화 콘티",
        storyText: "주인공이 교실 문을 연다.",
        language: "ko",
        artStyleId: "webtoon-clean",
        dryRun: true,
      }).ok,
    ).toBe(true);

    expect(
      validateAgentToolInput("studio.account.save_story", {
        operationId: opId,
        sessionId: "sess-1",
        expectedRevision: -1,
        title: "1화 콘티",
        storyText: "본문",
        language: "ko",
        artStyleId: "webtoon-clean",
      }).ok,
    ).toBe(false);

    expect(
      validateAgentToolInput("studio.account.generate_text", {
        operationId: opId,
        presetId: "webtoon-dialogue",
        language: "ko",
        values: { scene: "비 오는 골목에서 두 사람이 재회한다." },
        maxCredits: 0,
        dryRun: true,
      }).ok,
    ).toBe(true);

    expect(
      validateAgentToolInput("studio.account.generate_text", {
        operationId: opId,
        presetId: "webtoon-dialogue",
        language: "ko",
        values: { scene: "장면" },
        maxCredits: -5,
      }).ok,
    ).toBe(false);

    expect(
      validateAgentToolInput("studio.account.status", { unexpected: true }).ok,
    ).toBe(false);

    expect(
      validateAgentToolInput("studio.local.assemble_storyboard_cuts", {
        operationId: opId,
        scriptText: "1컷\n서준: 출발하자.",
        mode: "append",
        canvasWidth: 720,
        dryRun: true,
      }).ok,
    ).toBe(true);

    expect(
      validateAgentToolInput("studio.local.assemble_storyboard_cuts", {
        operationId: opId,
        scriptText: "   ",
        mode: "append",
      }).ok,
    ).toBe(false);

    expect(
      validateAgentToolInput("studio.local.assemble_storyboard_cuts", {
        operationId: opId,
        scriptText: "서준: 안녕",
        mode: "overwrite",
      }).ok,
    ).toBe(false);

    expect(
      validateAgentToolInput("studio.local.assemble_storyboard_cuts", {
        operationId: opId,
        scriptText: "서준: 안녕",
        unexpectedKey: true,
      }).ok,
    ).toBe(false);
  });

  it("compiles and redacts story prompts identically to MCP account tools", () => {
    const compiled = compileStoryPromptForAgent({
      presetId: "webtoon-dialogue",
      language: "ko",
      values: { scene: "연락처는 010-1234-5678 이에요. 주인공이 인사해요." },
    });
    expect(compiled.ok).toBe(true);
    if (compiled.ok) {
      expect(compiled.inputRedacted).toBe(true);
      expect(compiled.redactedCount).toBeGreaterThan(0);
      expect(compiled.user).not.toContain("010-1234-5678");
    }

    const failed = compileStoryPromptForAgent({
      presetId: "non-existent-preset",
      language: "ko",
      values: { scene: "테스트" },
    });
    expect(failed.ok).toBe(false);
  });

  it("runs local preflight and reverse checks without network calls", () => {
    const preflight = runLocalPreflightCheck({
      prompt: "딥페이크 만들어줘",
      activeTool: "background",
      imageConfigured: true,
      textConfigured: true,
      connectionLabel: "연결됨",
      connectionOk: true,
    });
    expect(preflight.safety.verdict).toBe("blocked");

    const reverse = runLocalReverseCheck("민수: 안녕?\n서연: \"오랜만이야.\"\n연락처 010-9999-8888");
    expect(reverse.lineCount).toBe(3);
    expect(reverse.dialogueLineCount).toBe(2);
    expect(reverse.redactedPiiCount).toBeGreaterThan(0);
    expect(reverse.summaryKo).toContain("민감 정보 후보");
  });
});
