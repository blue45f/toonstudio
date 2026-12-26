import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const BG3D_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const CREATOR_DIRECTORY = dirname(BG3D_DIRECTORY);

function readCreatorSource(relativePath: string): string {
  return readFileSync(join(CREATOR_DIRECTORY, relativePath), "utf8");
}

function productionTypeScriptFiles(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...productionTypeScriptFiles(path));
      continue;
    }
    if (!/\.tsx?$/u.test(entry.name) || /\.test\.tsx?$/u.test(entry.name)) continue;
    files.push(path);
  }
  return files;
}

describe("Studio BG3D command integration boundary", () => {
  it("owns every production history mutation through the typed adapter", () => {
    const adapterPath = join(BG3D_DIRECTORY, "studio-bg3d-history-command-adapter.ts");
    const legacyMutation = /history(?:Index)?Ref\.current\s*(?:=|\+=|-=|\+\+|--|\.push|\.splice)/u;
    const offenders = productionTypeScriptFiles(BG3D_DIRECTORY)
      .filter((path) => path !== adapterPath)
      .filter((path) => legacyMutation.test(readFileSync(path, "utf8")))
      .map((path) => path.slice(BG3D_DIRECTORY.length + 1));

    expect(offenders).toEqual([]);
  });

  it("routes immediate, debounced, restore, undo and redo through one timeline", () => {
    const sceneOps = readCreatorSource("bg3d/studio-bg3d-editor-scene-ops-host.ts");
    const restore = readCreatorSource("bg3d/useStudioBg3dEditorRestoreEffects.ts");
    const state = readCreatorSource("bg3d/useStudioBg3dEditorState.ts");

    expect(sceneOps).toContain("commitStudioBg3dHistoryTransition(commandHistoryRefs");
    expect(sceneOps).toContain("stepUnifiedStudio3dHistory(commandHistoryRefs, grade, direction)");
    expect(sceneOps).toContain("resetStudioBg3dCommandHistory(");
    const checkpoint = readCreatorSource("bg3d/studio-bg3d-scene-history-checkpoint.ts");
    expect(restore).toContain("return scheduleStudioBg3dSceneHistoryCheckpoint({");
    expect(restore).toContain("refs: commandHistoryRefs, scene: { primitives, customModels, document: sceneBaseDocument }");
    expect(checkpoint).toContain("input.onCommit(commitStudioBg3dDebouncedHistory(input.refs,");
    expect(restore).toContain("clearStudioBg3dCommandHistory(commandHistoryRefs)");
    expect(restore).toContain("resetStudioBg3dCommandHistory(");
    expect(state).toContain("historyCommandTimelineRef");
  });

  it("keeps the precision-modeling bridge connected and preserves the live canonical scene first", () => {
    const panels = readCreatorSource("studio-cuttoon-editor/StudioCuttoonEditorPanels.tsx");
    const stack = readCreatorSource("StudioThreeDPreviewPanelStack.tsx");
    const editor = readCreatorSource("bg3d/useStudioBg3dEditor.ts");
    const shotHost = readCreatorSource("bg3d/studio-bg3d-editor-shot-host.ts");
    const workbench = readCreatorSource("bg3d/StudioBg3dProSuitePanelContent.tsx");
    expect(panels).toContain("onOpenPrecisionModeler={onOpenPrecisionModeler}");
    expect(panels).toContain("useLayoutEffect(() => { backplateSessionRef.current = s; });");
    const launchStart = panels.indexOf("const onOpenPrecisionModeler = useCallback(");
    const launchEnd = panels.indexOf("}, []);", launchStart);
    expect(launchStart).toBeGreaterThanOrEqual(0);
    expect(launchEnd).toBeGreaterThan(launchStart);
    // 권한을 기다리거나 거부된 경우에는 이유만 알리고 편집 중인 장면을 닫지 않는다.
    const launch = panels.slice(launchStart, launchEnd).replace(/\/\/[^\n]*/gu, "").replace(/\s+/gu, " ").trim();
    expect(launch).toContain([
      "const cur = backplateSessionRef.current;",
      'if (cur.hybridDccRouteAccess !== "allowed") {',
      'cur.openHybridDccWorkspace("model");',
      "return;",
      "}",
      "cur.setBg3dInitialDataUrl(undefined);",
      "cur.setBg3dInitialScene(scene);",
      "cur.setBg3dOpen(false);",
      'cur.openHybridDccWorkspace("model");',
    ].join(" "));
    expect(stack).toContain("onOpenPrecisionModeler ? { onOpenPrecisionModeler } : {}");
    const bound = editor.indexOf("const onOpenPrecisionModeler = props.onOpenPrecisionModeler");
    const handler = editor.indexOf("h.handleOpenPrecisionModeler = onOpenPrecisionModeler", bound);
    const capture = editor.indexOf('const scene = h.readCurrentCanonicalScene?.("precision-modeler")', handler);
    const guard = editor.indexOf("if (!scene) return;", capture);
    const transfer = editor.indexOf("onOpenPrecisionModeler(scene)", guard);
    expect(bound).toBeGreaterThanOrEqual(0);
    expect(handler).toBeGreaterThan(bound);
    expect(capture).toBeGreaterThan(handler);
    expect(guard).toBeGreaterThan(capture);
    expect(transfer).toBeGreaterThan(guard);
    expect(shotHost).toContain("h.readCurrentCanonicalScene = readCurrentCanonicalScene");
    expect(shotHost).toContain('return readCurrentCanonicalScene("shot")');
    expect(workbench).toContain('data-testid="studio-bg3d-open-precision-modeler"');
    expect(workbench).toContain("disabled={locked || !onOpenPrecisionModeler}");
    expect(workbench).toContain("onClick={onOpenPrecisionModeler}");
    expect(workbench).toContain("배경 속 물체를 자동으로 바꾸지 않아요");
  });
});
