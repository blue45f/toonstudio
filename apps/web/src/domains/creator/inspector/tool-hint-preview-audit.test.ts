import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { readStudioBg3dEditorSource } from "../bg3d/read-studio-bg3d-editor-source";
import { resolveMainMenuHint } from "../workspace/studio-main-menu-hints";

const SOURCES = {
  background3d: readStudioBg3dEditorSource(),
  frame: readFileSync(new URL("../StudioFrameAnimationPanel.tsx", import.meta.url), "utf8"),
  // The navigator's batch toolbar (and its hints) live in the extracted BatchBar module.
  layer: [
    "../layer/StudioLayerNavigator.tsx",
    "../layer/StudioLayerNavigatorBatchBar.tsx",
  ]
    .map((path) => readFileSync(new URL(path, import.meta.url), "utf8"))
    .join("\n"),
  mainMenu: readFileSync(new URL("../workspace/StudioMainMenu.tsx", import.meta.url), "utf8"),
  menubar: readFileSync(new URL("../StudioMenubarContent.tsx", import.meta.url), "utf8"),
  vrm: readFileSync(new URL("../vrm/studio-vrm-viewport-hint-i18n.ts", import.meta.url), "utf8"),
} as const;

function authoredPreview(source: string, id: string): string | null {
  const start = source.indexOf(`id: "${id}"`);
  expect(start, `missing hint id ${id}`).toBeGreaterThanOrEqual(0);
  const preview = source.slice(start, start + 700).match(/preview:\s*"([a-z0-9-]+)"/u);
  return preview?.[1] ?? null;
}

describe("Studio tool-hint preview authorship audit", () => {
  it.each([
    ["file", "main-menu-file", "file-workflow"],
    ["edit", "main-menu-edit", "edit-workflow"],
    ["view", "main-menu-view", "view-workflow"],
    ["filter", "main-menu-filter", "filter"],
    ["brush", "main-menu-draw", "draw-workflow"],
    ["ai", "main-menu-ai", "ai-assist"],
    ["help", "main-menu-help", "settings"],
  ] as const)("주 메뉴의 %s 그룹에서 %s 힌트에 %s 그림을 연결한다", (groupId, id, preview) => {
    expect(SOURCES.mainMenu).toContain("resolveMainMenuHint(group, t)");
    const hint = resolveMainMenuHint({ id: groupId, label: groupId, items: [] }, key => key);
    expect(hint).toMatchObject({ id, preview });
  });

  it.each([
    ["menubar", "menubar-undo", "undo"],
    ["menubar", "menubar-redo", "redo"],
    ["menubar", "menubar-history", "history"],
    ["menubar", "menubar-assets", "assets"],
    ["menubar", "menubar-bubbles", "bubble"],
    ["menubar", "menubar-download", "export"],
    ["menubar", "menubar-export-options", "export-options"],
    ["menubar", "menubar-project", "project"],
    ["menubar", "menubar-immersive", "fullscreen"],
    ["menubar", "menubar-save-draft", "save"],
    ["menubar", "menubar-publish", "publish"],
    ["frame", "frame-reorder-previous", "frame-reorder"],
    ["frame", "frame-reorder-next", "frame-reorder"],
    ["frame", "frame-duplicate", "frame-duplicate"],
    ["frame", "frame-delete", "frame-delete"],
    ["frame", "frame-capture", "frame-capture"],
    ["frame", "frame-playback", "frame-playback"],
  ] as const)("keeps %s:%s on the authored %s visual", (sourceName, id, preview) => {
    expect(authoredPreview(SOURCES[sourceName], id)).toBe(preview);
  });

  it.each([
    ["background3d", "bg3d:transform:translate", "object-translate"],
    ["background3d", "bg3d:transform:rotate", "object-rotate"],
    ["background3d", "bg3d:transform:scale", "object-scale"],
    ["background3d", "bg3d:view:quad", "quad-view"],
    ["background3d", "bg3d:history:undo", "undo"],
    ["background3d", "bg3d:history:redo", "redo"],
    ["background3d", "bg3d:transform:snap", "object-snap"],
    ["background3d", "bg3d:object:ground", "object-ground"],
    ["background3d", "bg3d:object:origin-ground", "object-ground"],
    ["background3d", "bg3d:camera:focus-selection", "camera-zoom"],
    ["background3d", "bg3d:camera:zoom-in", "camera-zoom"],
    ["background3d", "bg3d:camera:zoom-out", "camera-zoom"],
    ["background3d", "bg3d:camera:reset", "camera-reset"],
    ["background3d", "bg3d:view:line-preview", "line-art"],
    ["vrm", "vrm:history:undo", "undo"],
    ["vrm", "vrm:history:redo", "redo"],
    ["vrm", "vrm:camera:zoom-in", "camera-zoom"],
    ["vrm", "vrm:camera:zoom-out", "camera-zoom"],
    ["vrm", "vrm:camera:reset", "camera-reset"],
    ["vrm", "vrm:camera:turntable", "camera-orbit"],
  ] as const)("keeps %s:%s on the spatially correct %s visual", (sourceName, id, preview) => {
    expect(authoredPreview(SOURCES[sourceName], id)).toBe(preview);
  });

  it.each([
    ["layer-batch-show", "layer-visibility"],
    ["layer-batch-hide", "layer-visibility"],
    ["layer-batch-lock", "layer-lock"],
    ["layer-batch-unlock", "layer-lock"],
    ["layer-batch-merge-selected", "layer-merge"],
    ["layer-batch-flatten-visible", "layer-merge"],
    ["layer-batch-more", "layer-actions"],
  ] as const)("keeps layer action %s on the %s visual", (id, preview) => {
    expect(authoredPreview(SOURCES.layer, id)).toBe(preview);
  });
});
