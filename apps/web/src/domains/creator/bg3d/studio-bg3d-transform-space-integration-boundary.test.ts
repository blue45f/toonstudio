
import { describe, expect, it } from "vitest";

import { STUDIO_3D_ACTION_LABELS } from "../scene-3d/viewport-ui/studio-3d-terminology";
import { readStudioBg3dEditorSource } from "./read-studio-bg3d-editor-source";

const source = readStudioBg3dEditorSource();

describe("Studio BG3D transform-space integration boundary", () => {
  it("preserves the established mode defaults until the user explicitly chooses an axis space", () => {
    expect(source).toContain(
      'transformSpaceOverride ?? (transformMode === "rotate" ? "local" : "world")',
    );
    expect(source).toContain('space={transformSpace}');
    expect(source).not.toContain(
      'space={transformMode === "rotate" ? "local" : "world"}',
    );
  });

  it("keeps one explicit local/global preference stable across transform-tool changes", () => {
    expect(source).toContain(
      "const [transformSpaceOverride, setTransformSpaceOverride]",
    );
    expect(source).toContain('data-testid="bg3d-transform-space-toggle"');
    expect(source).toContain(
      'return effective === "local" ? "world" : "local";',
    );
    expect(source).not.toContain("setTransformSpaceOverride(null);");
  });

  it("exposes the current axis mode accessibly without writing scene history", () => {
    expect(source).toContain(
      'aria-pressed={transformSpace === "local"}',
    );
    expect(STUDIO_3D_ACTION_LABELS.objectAxis).toBe("객체 축");
    expect(STUDIO_3D_ACTION_LABELS.worldAxis).toBe("공간 축");
    expect(source).toContain(
      '{transformSpace === "local" ? STUDIO_3D_ACTION_LABELS.objectAxis : STUDIO_3D_ACTION_LABELS.worldAxis}',
    );

    const toggleStart = source.indexOf('data-testid="bg3d-transform-space-toggle"');
    const toggleEnd = source.indexOf("</StudioToolHintTarget>", toggleStart);
    const toggleSource = source.slice(toggleStart, toggleEnd);
    expect(toggleSource).not.toContain("commitScene");
    expect(toggleSource).not.toContain("historyRef");
    expect(toggleSource).not.toContain("setSceneBaseDocument");
  });
});
