import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { readStudioCuttoonEditorHostSource } from "../studio-cuttoon-editor/read-studio-cuttoon-editor-source";

const shellDir = dirname(fileURLToPath(import.meta.url));
const creatorDir = join(shellDir, "..");

function source(path: string): string {
  return readFileSync(join(creatorDir, path), "utf8");
}

describe("studio shell floating integration", () => {
  it("registers every persistent drawing chrome target without owning transient safety UI", () => {
    const huddle = source("live/huddle/StudioP2pHuddleLauncher.tsx");
    expect(source("studio-shell/StudioDocumentWindowHub.tsx"))
      .toContain('data-studio-document-window-hub-bar="true"');
    expect(source("studio-shell/StudioDocumentWorkspaceDock.tsx"))
      .toContain('data-studio-shell-floating-target="document-tools"');
    expect(source("StudioDraftSaveCenterImpl.tsx"))
      .toContain("data-studio-shell-force-visible");
    expect(source("brush/StudioDrawOptionsBar.tsx"))
      .toContain('data-studio-draw-options-dock={docked ? "true" : undefined}');
    // Device calibration remains available as a dedicated panel, but it is no longer a permanent
    // canvas launcher. Drawing and selection share the canonical bottom context surface instead.
    expect(source("StudioOptionsBars.tsx")).not.toContain("StudioDrawingInputDeck");
    expect(source("brush/StudioDrawingInputDeckPanel.tsx"))
      .toContain('data-studio-drawing-input-deck-panel="true"');
    expect(source("offline/StudioOfflinePanel.tsx"))
      .toContain('data-studio-shell-floating-target="offline-readiness"');
    // 대기 중이고 오류가 없는 런처만 상단 자리로 옮기며, 진행 중인 대화·알림은 기존 플로팅을 유지한다.
    expect(huddle).toContain('const idleTarget = placement === "floating" && !active && !open && !notice && !snapshot?.error ? chromeTarget : null');
    expect(huddle).toContain('const dockPlacement = idleTarget ? "inline" : placement');
    expect(huddle).toContain('data-studio-shell-floating-target={dockPlacement === "floating" ? "collaboration" : undefined}');
    expect(huddle).toContain('return idleTarget ? createPortal(dock, idleTarget) : dock');
    expect(source("StudioWorkspaceArrangementToolbar.tsx"))
      .toContain('data-studio-shell-floating-target="workspace-arrangement"');
    expect(source("StudioWorkspaceArrangementControls.tsx"))
      .toContain('data-studio-shell-force-visible={arranging ? "true" : undefined}');
    expect(source("studio-cuttoon-editor/studio-cuttoon-stage-pointers-down-draw.ts"))
      .toContain('setStudioStrokeFocusActivity("canvas-stroke", true)');
    expect(readStudioCuttoonEditorHostSource())
      .toContain('setStudioStrokeFocusActivity("canvas-stroke", false)');
    expect(huddle).toContain("subscribeStudioStrokeFocusActivity(");
    expect(huddle).toContain('studioStrokeFocusActivitySnapshot() === "drawing"');
  });

  it("keeps standalone phone status lanes and editor-owned offline details without duplicate floating UI", () => {
    const saveCenter = source("StudioDraftSaveCenterImpl.tsx");
    const offline = source("offline/StudioOfflinePanel.tsx");
    const routeCss = source("../../shared/styles/studio-route.css");
    const huddle = source("live/huddle/StudioP2pHuddleLauncher.tsx");
    const manager = source("studio-shell/StudioShellFloatingLayoutManager.tsx");
    const editorView = source("studio-cuttoon-editor/StudioCuttoonEditorView.tsx");
    expect(editorView).toContain("{s.saveSyncStore ? (\n          <Suspense fallback={null}>\n            <StudioSaveStatusChromeMount");
    expect(saveCenter).toContain("const attentionSummaryTarget = criticalSaveLabel && editorStatusSlot ? editorStatusSlot.summary : null;");
    expect(saveCenter).toContain('registerEditorSummaryNotice(attentionSummaryTarget, "draft-save-attention")');
    expect(saveCenter).toContain("var(--studio-canvas-bottom-inset,7rem)+4.25rem");
    expect(offline).toContain('const shouldShowPanel = connectivity.mode !== "online"');
    expect(offline).toContain("if (!shouldShowPanel && !editor) return null;");
    const portalStart = offline.indexOf("if (editor) return"), fallbackStart = offline.lastIndexOf("return (");
    expect(portalStart).toBeGreaterThan(-1);
    expect(fallbackStart).toBeGreaterThan(portalStart);
    const inline = offline.slice(portalStart, fallbackStart), standalone = offline.slice(fallbackStart);
    expect(inline).toContain('data-studio-offline-presentation="status-center"');
    expect(inline).toContain("</section>, editor.element)");
    expect(inline).toContain("importantSummary ? createPortal");
    expect(inline).toContain("</span>, modalStatusHost ?? editor.summary)");
    expect(inline).toContain("modalStatusHost ? createPortal(manualNotice, modalStatusHost) : manualNotice");
    expect(inline).not.toContain("data-studio-shell-floating-target");
    // 독립 안내는 실측 도크와 캔버스 인셋 중 큰 여백 위에 놓고 44px 요약 타깃을 유지한다.
    expect(standalone).toContain("bottom-[max(calc(var(--studio-canvas-bottom-inset,3.25rem)+0.75rem),calc(var(--studio-mobile-dock-measured-height,0px)+0.75rem))]");
    expect(standalone).toContain('className="min-h-11 cursor-pointer');
    expect(routeCss).toContain("--studio-mobile-dock-compact-height: calc(64px + env(safe-area-inset-bottom));");
    expect(routeCss).toContain("--studio-canvas-bottom-inset: max(var(--studio-mobile-dock-expanded-height), var(--studio-mobile-dock-measured-height, 0px));");
    expect(routeCss).toContain('body[data-studio-mobile-dock-present="true"] [data-studio-shell-floating-target="offline-readiness"] {\n    bottom: calc(var(--studio-canvas-bottom-inset, 7rem) + 5rem) !important;');
    expect(routeCss).toContain('body[data-studio-mobile-selection-actions-open="true"] [data-studio-shell-floating-target="offline-readiness"] {\n    bottom: calc(var(--studio-canvas-bottom-inset, 7rem) + 9.5rem) !important;');
    expect(routeCss).toContain('body[data-studio-mobile-draw-sheet-active="true"] [data-studio-shell-floating-target="offline-readiness"] {\n    bottom: min(calc(var(--studio-canvas-bottom-inset, 7rem) + var(--studio-mobile-active-draw-height, 16.5rem) + 0.75rem), calc(100dvh - env(safe-area-inset-top) - 5rem));');
    expect(standalone).toContain('data-studio-shell-floating-target="offline-readiness"');
    expect(standalone).toContain('data-studio-shell-force-visible="true"');
    expect(huddle).toContain("var(--studio-canvas-bottom-inset,7rem)+4.25rem");
    expect(huddle).toContain("studio-p2p-huddle-dock pointer-events-none");
    expect(huddle).toContain("studio-p2p-huddle-panel pointer-events-auto");
    expect(huddle).toContain('className="pointer-events-auto ml-auto');
    expect(manager).toContain("var(--studio-canvas-bottom-inset,7rem)+0.75rem");
    expect(manager).toContain("보기 설정");
    expect(manager).toContain("{visibleCount}개");
  });

  it("embeds workspace chat beside work actions without duplicating the floating launcher", () => {
    const space = source("virtual-space/StudioVirtualSpacePage.tsx");
    // 페이지 셸은 StudioVirtualSpacePageRoot로 분리됐고 Page가 재수출한다.
    const spaceRoot = source("virtual-space/StudioVirtualSpacePageRoot.tsx");
    expect(space).toContain('from "./StudioVirtualSpacePageRoot"');
    // 클래식 2D 기본 복귀(2026-10-13 소유자 결정) 이후 공간 라우트는 LiveCollaborationProvider를
    // 다시 마운트한다. 다만 showHuddleLauncher={false}라 플로팅 허들 런처는 중복되지 않고,
    // 공간 안 소통은 클래식 경험이 담당한다. 3D 엔진 무대(Godot·Unity 임베드)는
    // 2026-10-21 소유자 결정으로 제거되어 셸에 어떤 SpaceEmbed도 남지 않는다.
    expect(spaceRoot).toContain("StudioLiveCollaborationProvider");
    expect(spaceRoot).toContain("showHuddleLauncher={false}");
    expect(spaceRoot).not.toContain("<StudioP2pHuddleLauncher");
    expect(spaceRoot).toContain("<VirtualSpaceExperience");
    expect(spaceRoot).not.toContain("SpaceEmbed");
  });

  it("lazy-loads the durable manager inside the document lifetime boundary", () => {
    const layout = source("studio-router/StudioDocumentLayout.tsx");
    const host = source("studio-shell/StudioShellFloatingLayoutHost.tsx");
    expect(layout).toContain('import("../studio-shell/StudioShellFloatingLayoutHost")');
    expect(layout).toContain("<StudioShellFloatingLayoutHost />");
    expect(layout.indexOf("{children}"))
      .toBeLessThan(layout.indexOf("<StudioShellFloatingLayoutHost />"));
    expect(host).toContain("<StudioShellFloatingLayoutProvider>");
    expect(host).toContain("<StudioShellFloatingLayoutManager />");
  });

  it("keeps WYSIWYG movement keyboard-accessible, lockable and below modal chrome", () => {
    const target = source("studio-shell/StudioShellFloatingTarget.tsx");
    expect(target).toContain("setStudioFloatingSurfaceDock");
    expect(target).toContain("setStudioFloatingSurfaceLock");
    expect(target).toContain("disabled={layout.positionLocked}");
    expect(target).toContain("disabled={layout.sizeLocked}");
    expect(target).toContain('data-studio-shell-floating-handle={surfaceId}');
    expect(target).toContain('data-studio-shell-floating-dock-guide={surfaceId}');
    expect(target).toContain('aria-label={`${definition.label} 도킹 위치`}');
    expect(target).toContain("const managedVisible = preferredVisible || forceVisible");
    expect(target).toContain("setSurfaceMounted(surfaceId, node !== null)");
    expect(target).toContain("if (!node || !managedVisible || !positionEnabled)");
    expect(target).toContain("zIndex: 119");
    expect(target).not.toContain('node.style.removeProperty("width")');
    expect(target).toContain('node.style.setProperty("translate", "none")');
    expect(target).toContain('"translate",');
    expect(target).toContain('typeof ResizeObserver === "undefined"');

    const provider = source("studio-shell/StudioShellFloatingLayoutProvider.tsx");
    expect(provider).not.toContain("navigator.storage");
    expect(provider).toContain('"data-studio-shell-stroke-auto-hide"');
    expect(provider).toContain("studioStrokeFocusActivitySnapshot");
    expect(provider).toContain("STUDIO_SHELL_DRAWING_AUTO_HIDE_RELEASE_MS");

    const manager = source("studio-shell/StudioShellFloatingLayoutManager.tsx");
    expect(manager).toContain('aria-keyshortcuts="Control+Shift+L Meta+Shift+L"');
    expect(manager).toContain("z-[70]");
    expect(manager).toContain("drawingAutoHideRunning");
    expect(manager).toContain("shell.autoHideWhileDrawing");
    expect(manager).toContain("shell.drawingAutoHideActive");
    expect(manager).toContain("플랫폼 규격");
    expect(manager).toContain("펜으로 그리는 동안 자동 숨김");
    expect(manager).toContain("data-studio-shell-drawing-auto-hide-active");
    expect(manager).toContain("data-studio-shell-mounted-state");
    expect(manager).toContain("data-studio-shell-focus-mode");
    expect(manager).toContain("--studio-canvas-bottom-inset");
    expect(manager).toContain("StudioDesktopFloatingSurface");
    expect(manager).toContain("STUDIO_FLOATING_MENU_LAYOUTS.viewOptions");
    expect(manager).toContain('data-studio-shell-view-options-panel');
    expect(manager).toContain("useMediaQuery(STUDIO_DESKTOP_FLOATING_QUERY)");
  });
});
