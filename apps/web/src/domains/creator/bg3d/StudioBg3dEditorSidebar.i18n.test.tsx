// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { resolveTranslationForDisplay, useI18n } from "@/shared/lib/i18n";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { StudioBg3dEditorSidebar } from "./StudioBg3dEditorSidebar";

const verified = vi.hoisted(() => ({ loaded: vi.fn(), ready: Promise.withResolvers<void>() }));
vi.mock("./studio-bg3d-editor-runtime-bindings", async () => {
  const { Suspense, useState } = await import("react");
  const { LayoutTemplate, Home } = await import("lucide-react");
  return {
    Suspense, useState, LayoutTemplate, Home,
    StudioBg3dActionFooter: () => null,
    StudioBg3dWebtoonBackgroundPicker: () => null,
    StudioBg3dSceneTemplatePanel: () => null,
    StudioBg3dRoomBuilderPanel: () => null,
    StudioBg3dUserTemplateLibraryPanel: () => <div data-testid="mock-user-template-panel" />,
    BG_PANEL_TABS: [],
  };
});
vi.mock("./StudioBg3dVerifiedScenesPanel", async () => {
  verified.loaded();
  await verified.ready.promise;
  return { StudioBg3dVerifiedScenesPanel: () => <div data-testid="mock-verified-panel" /> };
});
vi.mock("./StudioMarketplaceModelImportMount", () => ({ StudioMarketplaceModelImportMount: () => null }));
vi.mock("./StudioBg3dSceneDirectorPanel", () => ({ StudioBg3dSceneDirectorPanel: () => null }));
vi.mock("./StudioBg3dTaskNavigation", () => ({ StudioBg3dTaskNavigation: () => null }));
vi.mock("./StudioBg3dEditorSidebarExtras", () => ({ StudioBg3dEditorSidebarExtras: () => null }));
vi.mock("./StudioBg3dGlbTexturePaintMount", () => ({ StudioBg3dGlbTexturePaintMount: () => null }));
vi.mock("./StudioBg3dMissingTexturePanel", () => ({ StudioBg3dMissingTexturePanel: () => null }));
vi.mock("./StudioBg3dSkpInteractionPanel", () => ({ StudioBg3dSkpInteractionPanel: () => null }));
vi.mock("./StudioBg3dSidebarOutputTools", () => ({ StudioBg3dSidebarOutputTools: () => null }));
vi.mock("./StudioBg3dDesktopWindowOpacity", () => ({ StudioBg3dDesktopWindowOpacity: () => null }));
vi.mock("./useStudioBg3dWebglContextState", () => ({ useStudioBg3dWebglContextState: () => "ready" }));
vi.mock("./studio-bg3d-grade-plates", () => ({ listOfferedStudio3dCommands: () => [] }));

const host = {
  open: false, activePanelTab: "templates", hideOnTab: (tab: string) => tab !== "templates",
  primitives: [], customModels: [], sharedCharacterCaptureElementIds: [],
  templateLibrary: [{ id: "synthetic-template" }], sceneBaseDocument: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
  ltToneSettings: { type: "color" }, applyingTemplateId: null, sharedStageUpdateBlockedReason: null,
} as unknown as StudioBg3dEditorHostBag;
afterEach(() => { cleanup(); useI18n.getState().setLang("ko"); });

describe("Sidebar first-render copy", () => {
  it("localizes the closed disclosures before lazy loading, including the loading state and live language changes", async () => {
    useI18n.getState().setLang("en");
    render(<StudioBg3dEditorSidebar h={host} />);
    const verifiedDisclosure = screen.getByTestId("bg3d-sidebar-verified-scenes-disclosure") as HTMLDetailsElement;
    const userDisclosure = screen.getByTestId("bg3d-sidebar-user-template-library-disclosure") as HTMLDetailsElement;
    expect(verifiedDisclosure.open).toBe(false);
    expect(userDisclosure.open).toBe(false);
    expect(verified.loaded).not.toHaveBeenCalled();
    expect(resolveTranslationForDisplay("fr", "studio.bg3d.verified.title")).toBe("Verified model scenes");
    expect(screen.queryByTestId("mock-user-template-panel")).toBeNull();
    expect(within(verifiedDisclosure).getByText("Verified model scenes")).toBeTruthy();
    expect(within(verifiedDisclosure).getByText("Verified GLB scenes")).toBeTruthy();
    expect(within(userDisclosure).getByText("My templates")).toBeTruthy();
    expect(within(userDisclosure).getByText("1 template")).toBeTruthy();
    act(() => useI18n.getState().setLang("ko"));
    expect(within(verifiedDisclosure).getByText("검증 모델 장면")).toBeTruthy();
    expect(within(userDisclosure).getByText("1개")).toBeTruthy();
    act(() => useI18n.getState().setLang("en"));
    expect(verified.loaded).not.toHaveBeenCalled();
    verifiedDisclosure.open = true;
    fireEvent(verifiedDisclosure, new Event("toggle"));
    expect(await within(verifiedDisclosure).findByText("Loading verified scenes…")).toBeTruthy();
    expect(verified.loaded).toHaveBeenCalledOnce();
    await act(async () => { verified.ready.resolve(); });
    expect(await within(verifiedDisclosure).findByTestId("mock-verified-panel")).toBeTruthy();
  });
});
