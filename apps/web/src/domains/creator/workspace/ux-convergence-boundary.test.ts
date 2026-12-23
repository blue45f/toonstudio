import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

function source(path: string): string {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

describe("Studio UX convergence boundary", () => {
  it("mounts one global workspace navigator and exposes root preference data", () => {
    const view = source(
      "apps/web/src/domains/creator/studio-cuttoon-editor/StudioCuttoonEditorView.tsx",
    );
    expect(view).toMatch(/import \{ StudioWorkspaceNavigator \} from "\.\.\/project\/StudioWorkspaceNavigator";/u);
    expect(view.match(/<StudioWorkspaceNavigator\s*\/>/gu)).toHaveLength(1);
    expect(view).toContain('id="studio-app-shell"');
    expect(view).toContain("data-studio-ui-density={uiDensityMode}");
    expect(view).toContain("data-studio-reduce-motion=");
    expect(view).toContain("data-studio-device-kind=");
  });

  it("gives every major workspace region a stable focus landmark", () => {
    const chrome = source("apps/web/src/domains/creator/workspace/chrome-ui.tsx");
    const toolRail = source("apps/web/src/domains/creator/workspace/chrome-tool-rail.tsx");
    // 상태 바는 2026-10-02 c984f3de6에서 전용 모듈로 옮겨졌고 chrome 모듈이 재수출한다.
    const statusBar = source("apps/web/src/domains/creator/workspace/chrome-status-ui.tsx");
    const workspace = source(
      "apps/web/src/domains/creator/studio-cuttoon-editor/StudioCuttoonEditorWorkspace.tsx",
    );
    const canvas = source(
      "apps/web/src/domains/creator/studio-cuttoon-editor/StudioCuttoonEditorCanvasColumn.tsx",
    );
    const inspector = source(
      "apps/web/src/domains/creator/StudioInspectorAsideShell.tsx",
    );

    expect(chrome).toContain('id = "studio-menubar"');
    expect(chrome).toContain('id = "studio-tool-belt"');
    expect(toolRail).toContain('id = "studio-tool-rail"');
    expect(chrome).toMatch(
      /export \{[^}]*\bStudioStatusBar\b[^}]*\} from "\.\/chrome-status-ui";/u,
    );
    expect(statusBar).toContain('id = "studio-status-bar"');
    expect(workspace).toContain('id="studio-workspace"');
    expect(canvas).toContain('id="studio-canvas-workspace"');
    expect(inspector).toContain('id="studio-inspector"');
  });

  it("keeps legacy empty states on the unified state primitive", () => {
    const panelUi = source("apps/web/src/domains/creator/studio-panel-ui.tsx");
    expect(panelUi).toContain('import { StudioSurfaceState } from "./workspace/StudioSurfaceState";');
    expect(panelUi).toContain('<StudioSurfaceState\n      state="empty"');
  });

  it("upgrades the overloaded project sheet into a searchable grouped center", () => {
    const menubar = source("apps/web/src/domains/creator/StudioMenubarContent.tsx");
    expect(menubar).toContain("StudioProjectCenterSearch");
    expect(menubar).toContain("StudioProjectCenterSection");
    expect(menubar).toContain('aria-label="프로젝트 센터"');
    expect(menubar).toContain("기획 · 제작");
    expect(menubar).toContain("버전 · 가져오기");
    expect(menubar).toContain("출고 준비");
  });
});
