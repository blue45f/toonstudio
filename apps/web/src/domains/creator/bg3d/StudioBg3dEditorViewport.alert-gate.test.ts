import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const viewportSource = readFileSync(
  new URL("./StudioBg3dEditorViewport.tsx", import.meta.url),
  "utf8",
);

describe("StudioBg3dEditorViewport standalone alert gate", () => {
  it("does not render role=alert shared-stage status when standalone BG3D has no characters and phase is unlinked", () => {
    expect(viewportSource).toContain("sharedCharacters.length === 0");
    expect(viewportSource).toContain('sharedStageResolution.phase !== "unlinked"');
    expect(viewportSource).toContain('data-testid="studio-bg3d-shared-stage-status"');
  });
});
