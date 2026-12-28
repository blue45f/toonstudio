import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const source = readFileSync(
  new URL("./studio-ai-client.ts", import.meta.url),
  "utf8",
);

function functionSource(startToken: string, endToken: string): string {
  const start = source.indexOf(startToken);
  const end = source.indexOf(endToken, start + startToken.length);
  if (start < 0 || end <= start) {
    throw new Error(`Missing AI codec boundary: ${startToken} -> ${endToken}`);
  }
  return source.slice(start, end);
}

describe("Studio AI on-demand codec boundary", () => {
  it("compose 원고 계획도 장면 코덱의 동적 경계를 유지한다", () => {
    const planning = readFileSync(new URL("./studio-comic-draft-planning.ts", import.meta.url), "utf8");
    expect(planning).not.toMatch(/import\s*\{[^}]*\}\s*from\s*["']\.\.\/workspace\/scenario-scenes["']/u);
    expect(planning).toContain('import("../workspace/scenario-scenes")');
    const nextStart = planning.indexOf("if (isNextScene)");
    const fullStart = planning.indexOf("if (!session.storyText.trim())", nextStart);
    expect(nextStart).toBeGreaterThanOrEqual(0);
    expect(fullStart).toBeGreaterThan(nextStart);
    const nextScene = planning.slice(nextStart, fullStart);
    const fullScript = planning.slice(fullStart);
    const nextLoad = nextScene.indexOf("await loadOptionalStudioAiCodec");
    const fullLoad = fullScript.indexOf("await loadOptionalStudioAiCodec");
    expect(nextLoad).toBeGreaterThan(0);
    expect(fullLoad).toBeGreaterThan(0);
    for (const guard of ["if (session.scenes.length === 0)", "if (remaining <= 0)", "if (sceneCountHint !== undefined", "if (context.length > 12_000)"]) {
      expect(nextScene.indexOf(guard)).toBeGreaterThanOrEqual(0);
      expect(nextScene.indexOf(guard)).toBeLessThan(nextLoad);
    }
    for (const guard of ["if (!session.storyText.trim())", "if (session.storyText.length > 12_000)", 'if (script.kind === "invalid")', 'if (script.kind === "structured")', "if (context.length > 12_000)"]) {
      expect(fullScript.indexOf(guard)).toBeGreaterThanOrEqual(0);
      expect(fullScript.indexOf(guard)).toBeLessThan(fullLoad);
    }
    expect(fullScript.slice(fullScript.indexOf('if (script.kind === "structured")'), fullLoad))
      .toContain('return { kind: "authored-script"');
  });
  it("keeps scenario planning validation ahead of its optional prompt codec", () => {
    const generateScenario = functionSource(
      "export async function generateScenarioScenes",
      "export async function generateStudioWriterRoomDraft",
    );

    expect(source).toContain(
      'import type { ScenarioScenesPlan } from "../workspace/scenario-scenes";',
    );
    expect(source).not.toMatch(
      /import\s*{[\s\S]*?buildScenarioScenesPrompt[\s\S]*?}\s*from\s*"\.\.\/workspace\/scenario-scenes"/,
    );
    expect(generateScenario).toContain(
      'import("../workspace/scenario-scenes")',
    );
    expect(generateScenario.indexOf("if (!trimmed)")).toBeLessThan(
      generateScenario.indexOf("loadOptionalStudioAiCodec(importScenarioCodec"),
    );
    expect(
      generateScenario.indexOf(
        "if (!isStudioTextAiConfigured(settings, transport))",
      ),
    ).toBeLessThan(
      generateScenario.indexOf("loadOptionalStudioAiCodec(importScenarioCodec"),
    );
    expect(generateScenario).toContain(
      "loadOptionalStudioAiCodec(importScenarioCodec, signal)",
    );
    expect(generateScenario).toContain(
      'return { ok: false, code: "network_error", error: networkErrorMessage(error) };',
    );
  });

  it("loads palette prompt parsing only for a configured palette request", () => {
    const suggestPalette = functionSource(
      "export async function suggestColorPalette",
      "export async function testAiConnection",
    );

    expect(source).toContain(
      'import type { PaletteSuggestion } from "../color/palette-suggest";',
    );
    expect(source).not.toMatch(
      /import\s*{[\s\S]*?buildPaletteSuggestPrompt[\s\S]*?}\s*from\s*"\.\.\/color\/palette-suggest"/,
    );
    expect(suggestPalette).toContain(
      'import("../color/palette-suggest")',
    );
    expect(suggestPalette.indexOf("if (!trimmed)")).toBeLessThan(
      suggestPalette.indexOf("loadOptionalStudioAiCodec(importPaletteCodec"),
    );
    expect(
      suggestPalette.indexOf(
        "if (!isStudioTextAiConfigured(settings, transport))",
      ),
    ).toBeLessThan(
      suggestPalette.indexOf("loadOptionalStudioAiCodec(importPaletteCodec"),
    );
    expect(suggestPalette).toContain(
      "loadOptionalStudioAiCodec(importPaletteCodec, transport.signal)",
    );
    expect(suggestPalette).toContain(
      'return { ok: false, code: "network_error", error: networkErrorMessage(error) };',
    );
  });
  it("loads Writer Room prompts only after transport admission through the bounded codec loader", () => {
    const writer = functionSource("export async function generateStudioWriterRoomDraft", "export async function translateDialogueBatch");
    expect(source).toContain('import type { StudioWriterRoomAiDraft } from "../workspace/writer-room-ai";');
    expect(source).not.toMatch(/import\s*\{[^}]*buildStudioWriterRoomAiPrompt[^}]*\}\s*from\s*"\.\.\/workspace\/writer-room-ai"/u);
    expect(writer).toContain('import("../workspace/writer-room-ai")');
    expect(writer.indexOf("if (!isStudioTextAiConfigured(settings, transport))")).toBeLessThan(writer.indexOf("loadOptionalStudioAiCodec(importWriterRoomCodec, signal)"));
    expect(writer).toContain('return { ok: false, code: "network_error", error: networkErrorMessage(error) };');
  });

});
