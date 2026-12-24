import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { readStudioCuttoonEditorHostSource } from "../studio-cuttoon-editor/read-studio-cuttoon-editor-source";

const hostSource = readStudioCuttoonEditorHostSource();
const menuSource = readFileSync(
  new URL("./main-menu-items-authoring.ts", import.meta.url),
  "utf8",
);

function functionBody(name: string, nextName: string): string {
  const start = hostSource.indexOf(`function ${name}`);
  const end = hostSource.indexOf(`function ${nextName}`, start + 1);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return hostSource.slice(start, end);
}

describe("webtoon platform canvas resize integration", () => {
  it("routes Canvas menu platform rows to the current document instead of new-work navigation", () => {
    expect(menuSource).toContain("ui.applyWebtoonCanvasPreset(preset.id)");
    expect(menuSource).not.toContain("ui.openQuickStart(preset.id)");
    expect(menuSource).toContain("현재 캔버스 · ${preset.labelKo}");
  });

  it("uses the existing element reflow and commits both canvas dimensions together", () => {
    const resize = functionBody("applyMagicResizePreset", "disarmAllPixelTools");

    expect(hostSource).toContain(
      "applyWebtoonCanvasPreset: (presetId) => applyMagicResizePreset",
    );
    expect(hostSource).toContain(
      "studioWebtoonCanvasMagicResizePresetForId(presetId)",
    );
    expect(resize).toContain(
      "computeMagicResize(elements, from, to, magicResizeStrategy)",
    );
    expect(resize.match(/\bcommit\(/gu)).toHaveLength(1);
    expect(resize).toContain("commit(nextElements as El[], { canvasW: to.width, canvasH: to.height, printFrames: undefined })");
  });
});
